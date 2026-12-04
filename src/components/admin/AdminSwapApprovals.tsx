import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '../ui/Text';
import { ShiftSwap, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { readableDates } from './LeaveDetailModal';
import { colors, fontSize, spacing } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { todayWIB } from '../../utils/dates';
import { weekdayOf } from '../../utils/shifts';

interface Props {
  currentAdmin: UserProfile;
  users: UserProfile[];
}

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const fmtDate = (d: string) => DAYS[weekdayOf(d)] + ', ' + readableDates(d);

/** Persetujuan tukar shift; pengajuan karyawan langsung masuk ke sini (status pending_admin). */
export const AdminSwapApprovals: React.FC<Props> = ({ currentAdmin, users }) => {
  const [swaps, setSwaps] = useState<ShiftSwap[]>([]);
  const [shifts, setShifts] = useState<WorkShift[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const companyId = currentAdmin.companyId || undefined;

  const load = useCallback(async () => {
    try {
      const from = todayWIB(new Date(Date.now() - 30 * 86400e3));
      const [list, sh] = await Promise.all([
        AttendanceService.getShiftSwaps({ companyId, fromDate: from, status: ['pending_admin', 'approved', 'rejected'] }),
        AttendanceService.getShifts(companyId),
      ]);
      setSwaps(list);
      setShifts(sh);
      setError(null);
    } catch (e: any) {
      setError('Gagal memuat tukar shift. (' + (e?.message || e) + ')');
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    load();
  }, [load]);

  const name = (id: string) => users.find((u) => u.id === id)?.fullName || 'Karyawan';
  const shiftLabel = (id?: string | null, off?: boolean) => {
    if (off) return 'libur';
    const s = shifts.find((x) => x.id === id);
    return s ? s.name + ' (' + s.startTime + ' sampai ' + s.endTime + ')' : 'jam kantor';
  };

  const decide = async (s: ShiftSwap, to: 'approved' | 'rejected') => {
    select();
    setBusyId(s.id);
    setError(null);
    try {
      await AttendanceService.setShiftSwapStatus(s.id, 'pending_admin', to, currentAdmin.id);
      succeed();
      await load();
    } catch (e: any) {
      fail();
      setError(e?.message || String(e));
    } finally {
      setBusyId(null);
    }
  };

  const pending = swaps.filter((s) => s.status === 'pending_admin').sort((a, b) => a.swapDate.localeCompare(b.swapDate));
  const decided = swaps.filter((s) => s.status !== 'pending_admin').slice(0, 8);

  const swapLine = (who: string, from: string, to: string) => (
    <Text style={styles.line}>
      <Text style={styles.person}>{who}</Text> dari {from} menjadi <Text style={styles.person}>{to}</Text>
    </Text>
  );

  return (
    <Card
      title="Tukar shift"
      subtitle={pending.length
        ? `${pending.length} pengajuan. Rekannya sudah diberi tahu dan masih bisa menolak.`
        : undefined}
    >
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 12 }} />
      ) : (
        <>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {pending.length === 0 ? (
            <Text style={styles.empty}>Tidak ada tukar shift yang menunggu persetujuan.</Text>
          ) : (
            pending.map((s) => {
              const mine = shiftLabel(s.requesterShiftId, s.requesterOff);
              const theirs = shiftLabel(s.partnerShiftId, s.partnerOff);
              return (
                <View key={s.id} style={styles.item}>
                  <View style={styles.itemBody}>
                    <Text style={styles.line}>{fmtDate(s.swapDate)}{s.department ? ', ' + s.department : ''}</Text>
                    {swapLine(name(s.requesterId), mine, theirs)}
                    {swapLine(name(s.partnerId), theirs, mine)}
                    {s.note ? <Text style={styles.note}>Alasan: {s.note}</Text> : null}
                  </View>
                  <View style={styles.actions}>
                    <Button title="Tolak" variant="outline" fullWidth={false} style={styles.btn} disabled={busyId === s.id} onPress={() => decide(s, 'rejected')} />
                    <Button title="Setujui" fullWidth={false} style={styles.btn} loading={busyId === s.id} onPress={() => decide(s, 'approved')} />
                  </View>
                </View>
              );
            })
          )}

          {decided.length > 0 && (
            <View style={styles.history}>
              <Text style={styles.label}>Keputusan terakhir</Text>
              {decided.map((s) => (
                <View key={s.id} style={styles.histRow}>
                  <Text style={styles.histText}>
                    {name(s.requesterId)} dan {name(s.partnerId)}, {fmtDate(s.swapDate)}
                  </Text>
                  <Text style={[styles.histStatus, { color: s.status === 'approved' ? colors.successInk : colors.dangerInk }]}>
                    {s.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </Card>
  );
};

const styles = StyleSheet.create({
  error: { color: colors.dangerInk, fontSize: fontSize.sm, marginBottom: spacing.sm },
  empty: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22 },
  item: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  itemBody: { flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0, gap: 2 },
  line: { fontSize: fontSize.sm, color: colors.ink, lineHeight: 23 },
  person: { fontWeight: '600' },
  note: { fontSize: fontSize.sm, color: colors.muted, lineHeight: 22 },
  actions: { flexDirection: 'row', flexGrow: 1, flexBasis: 240, maxWidth: 360, gap: spacing.sm },
  btn: { flex: 1 },
  history: { marginTop: spacing.md },
  label: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, marginBottom: spacing.xs },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  histText: { flex: 1, fontSize: fontSize.sm, color: colors.ink, lineHeight: 22 },
  histStatus: { fontSize: fontSize.sm, fontWeight: '600' },
});
