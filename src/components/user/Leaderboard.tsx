// Leaderboard karyawan: bulan berjalan, skor sama dengan Employee of the Month admin (utils/insights).
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '../ui/Text';
import { Feather } from '@expo/vector-icons';
import { Insights, buildInsights } from '../../utils/insights';
import { OfficeSettings, ShiftSwap, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { swapOverrides } from '../../utils/shifts';
import { todayWIB } from '../../utils/dates';
import { colors, fontSize, spacing } from '../../theme';
import { Modal } from '../ui/Modal';
import { t } from '../../i18n';

export type LeaderRow = Insights['leaderboard'][number];

/** Peringkat bulan ini untuk satu perusahaan. null = masih memuat. */
export function useLeaderboard(user: UserProfile, offices: OfficeSettings[]): LeaderRow[] | null {
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  useEffect(() => {
    const companyId = user.companyId || undefined;
    const today = todayWIB();
    const from = today.slice(0, 8) + '01';
    let alive = true;
    Promise.all([
      AttendanceService.getColleagues(),
      AttendanceService.getAttendanceBrief(from),
      AttendanceService.getShifts(companyId).catch(() => [] as WorkShift[]),
      AttendanceService.getShiftSwaps({ companyId, status: ['approved'], fromDate: from }).catch(() => [] as ShiftSwap[]),
    ])
      .then(([users, recs, shifts, swaps]) => {
        const withSwaps = users.map((u) => ({ ...u, shiftOverrides: swapOverrides(swaps, u.id) }));
        if (alive) setRows(buildInsights(withSwaps, recs, shifts, offices, from, today).leaderboard);
      })
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [user.id, user.companyId, offices]);
  return rows;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  user: UserProfile;
  rows: LeaderRow[] | null;
}

export const LeaderboardModal: React.FC<Props> = ({ visible, onClose, user, rows }) => {
  const me = rows?.find((r) => r.user.id === user.id);
  return (
    <Modal visible={visible} onClose={onClose} title="Peringkat bulan ini">
      {rows === null ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
      ) : (
        <View>
          <Text style={styles.me}>
            {me
              ? `Anda peringkat ${me.rank} dari ${rows.length} karyawan, dengan ${me.score} poin.`
              : 'Anda belum punya kehadiran bulan ini. Absen masuk untuk ikut peringkat.'}
          </Text>
          <Text style={styles.hint}>
            Tepat waktu tambah 3 poin, telat tambah 1, alpa kurang 5. Izin dan sakit yang disetujui tidak mengurangi poin. Lembur tidak dihitung.
          </Text>
          {rows.map((x) => {
            const mine = x.user.id === user.id;
            return (
              <View key={x.user.id} style={styles.row}>
                <Text style={[styles.rank, mine && styles.mine]}>{x.rank}</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.name, mine && styles.mine]}>
                    {x.user.fullName}
                    {mine ? ' (Anda)' : ''}
                  </Text>
                  <Text style={styles.sub}>
                    {[x.user.department, `${x.tepat} tepat waktu`, `${x.telat} telat`, `${x.alpha} alpa`].filter(Boolean).join(', ')}
                  </Text>
                </View>
                <Text style={[styles.score, mine && styles.mine]}>{x.score} poin</Text>
              </View>
            );
          })}
        </View>
      )}
    </Modal>
  );
};

/** Tombol kecil di header: ikon + peringkat sendiri. */
export const LeaderboardButton: React.FC<{ rank?: number; onPress: () => void; color?: string }> = ({ rank, onPress, color = colors.primaryDark }) => (
  <TouchableOpacity
    onPress={onPress}
    activeOpacity={0.7}
    accessibilityRole="button"
    accessibilityLabel={t(rank ? `Peringkat bulan ini, Anda nomor ${rank}` : 'Peringkat bulan ini')}
    style={styles.btn}
  >
    <Feather name="award" size={20} color={color} />
    {rank ? <Text style={[styles.btnText, { color }]}>{rank}</Text> : null}
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  me: { fontSize: fontSize.md, lineHeight: 25, fontWeight: '600', color: colors.ink },
  hint: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted, marginTop: 4, marginBottom: spacing.md },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rank: { width: 28, fontSize: fontSize.md, lineHeight: 24, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  name: { fontSize: fontSize.md, lineHeight: 24, fontWeight: '600', color: colors.ink },
  sub: { fontSize: fontSize.xs, lineHeight: 19, color: colors.muted },
  score: { fontSize: fontSize.sm, lineHeight: 24, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  mine: { color: colors.primaryDark },
  btn: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  btnText: { fontSize: fontSize.sm, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
