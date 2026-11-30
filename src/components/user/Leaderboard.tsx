// Leaderboard karyawan: bulan berjalan, skor sama dengan Employee of the Month admin (utils/insights).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Insights, buildInsights } from '../../utils/insights';
import { OfficeSettings, ShiftSwap, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { swapOverrides } from '../../utils/shifts';
import { todayWIB } from '../../utils/dates';
import { colors, radius } from '../../theme';
import { Modal } from '../ui/Modal';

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
      AttendanceService.getAllUsers(companyId),
      AttendanceService.getAllAttendances({ startDate: from, companyId }),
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
    <Modal visible={visible} onClose={onClose} title="Peringkat Bulan Ini">
      {rows === null ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
      ) : (
        <View>
          <View style={styles.meCard}>
            <Text style={styles.meLabel}>Peringkat kamu</Text>
            <Text style={styles.meRank}>{me ? `#${me.rank}` : '-'}</Text>
            <Text style={styles.meSub}>
              {me
                ? `dari ${rows.length} karyawan · ${me.score} poin`
                : 'Belum ada kehadiran bulan ini. Absen masuk untuk ikut peringkat.'}
            </Text>
          </View>
          <Text style={styles.hint}>
            Tepat waktu +3, telat +1, alpha -5. Izin dan sakit yang disetujui tidak mengurangi poin. Lembur tidak dihitung.
          </Text>
          {rows.map((x) => {
            const mine = x.user.id === user.id;
            return (
              <View key={x.user.id} style={[styles.row, mine && styles.rowMine]}>
                <Text style={[styles.rank, x.rank <= 3 && { color: colors.primary }]}>{x.rank}</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.name} numberOfLines={1}>
                    {x.user.fullName}
                    {mine ? ' (kamu)' : ''}
                  </Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {x.user.department || '-'} · {x.tepat} tepat · {x.telat} telat · {x.alpha} alpha
                  </Text>
                </View>
                <Text style={styles.score}>{x.score}</Text>
              </View>
            );
          })}
        </View>
      )}
    </Modal>
  );
};

/** Tombol kecil di header: ikon + peringkat sendiri. */
export const LeaderboardButton: React.FC<{ rank?: number; onPress: () => void }> = ({ rank, onPress }) => (
  <TouchableOpacity
    onPress={onPress}
    activeOpacity={0.7}
    accessibilityRole="button"
    accessibilityLabel={rank ? `Leaderboard, peringkat kamu ${rank}` : 'Leaderboard'}
    style={styles.btn}
  >
    <Feather name="award" size={18} color={colors.primaryDark} />
    {rank ? <Text style={styles.btnText}>#{rank}</Text> : null}
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  meCard: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 10,
  },
  meLabel: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  meRank: { fontSize: 28, fontWeight: '800', color: colors.primaryDark, fontVariant: ['tabular-nums'] },
  meSub: { fontSize: 12, color: colors.muted },
  hint: { fontSize: 11, color: colors.faint, marginBottom: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 10,
  },
  rowMine: { backgroundColor: colors.primarySoft, borderRadius: radius.md },
  rank: { width: 26, textAlign: 'center', fontWeight: '800', color: colors.muted, fontVariant: ['tabular-nums'] },
  name: { fontSize: 14, fontWeight: '700', color: colors.ink },
  sub: { fontSize: 11, color: colors.muted },
  score: { fontWeight: '800', color: colors.primary, fontVariant: ['tabular-nums'] },
  btn: {
    minHeight: 40,
    minWidth: 40,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  btnText: { fontSize: 12, fontWeight: '800', color: colors.primaryDark },
});
