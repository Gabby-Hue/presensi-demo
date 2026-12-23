import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '../ui/Text';
import { Feather } from '@expo/vector-icons';
import { UserProfile } from '../../types/attendance';
import { Payslip, PayrollService } from '../../services/payrollService';
import { printPayslip } from '../../services/printService';
import { select } from '../../services/feedbackService';
import { colors, fontSize, spacing } from '../../theme';
import { monthLabel, rupiah } from '../../utils/payroll';
import { Button } from '../ui/Button';
import { PayBreakdown } from '../ui/PayBreakdown';
import { t } from '../../i18n';

/** Slip gaji milik karyawan yang login (hanya yang sudah difinalkan admin). */
export const PayslipList: React.FC<{ user: UserProfile; openLatest?: boolean }> = ({ user, openLatest }) => {
  const [slips, setSlips] = useState<Payslip[] | null>(null);
  const [error, setError] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    PayrollService.getMySlips(user.id).then((list) => {
      setSlips(list);
      if (openLatest) setOpenId(list[0]?.id ?? null);
    }).catch(() => setError(true));
  }, [user.id]);

  if (error) return <Text style={styles.empty}>Slip gaji gagal dimuat. Periksa koneksi lalu buka lagi.</Text>;
  if (!slips) return <Text style={styles.empty}>Memuat slip gaji...</Text>;
  if (!slips.length) return <Text style={styles.empty}>Belum ada slip gaji. Slip muncul setelah gaji disahkan admin.</Text>;
  return (
    <View>
      {slips.map((s, i) => {
        const open = openId === s.id;
        return (
          <View key={s.id} style={i > 0 && styles.rule}>
            <TouchableOpacity style={styles.head} onPress={() => { select(); setOpenId(open ? null : s.id); }}
              accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={t('Slip gaji ' + monthLabel(s.month))}>
              <Text style={styles.month}>{monthLabel(s.month)}</Text>
              <Text style={styles.total}>{rupiah(s.total)}</Text>
              <Feather name={open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.muted} />
            </TouchableOpacity>
            {open && (
              <>
                <PayBreakdown pay={s} attendance={s.attendance} note={s.note} />
                <Button title="Cetak atau PDF" icon="printer" variant="outline" style={styles.btn} onPress={() => printPayslip(s, user.companyName)} />
              </>
            )}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  empty: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  rule: { borderTopWidth: 1, borderTopColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52 },
  month: { flex: 1, fontSize: fontSize.md, color: colors.ink },
  total: { fontSize: fontSize.md, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  btn: { marginVertical: spacing.md },
});
