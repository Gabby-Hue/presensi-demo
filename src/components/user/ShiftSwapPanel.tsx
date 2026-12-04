import React, { useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { ShiftSwap, ShiftSwapStatus, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { SelectDropdown } from '../ui/SelectDropdown';
import { colors, fontSize, radius, spacing, touch } from '../../theme';
import { select, succeed, fail } from '../../services/feedbackService';
import { shiftIdFor, DAY_LABELS, OFF, weekdayOf } from '../../utils/shifts';
import { scheduleFor } from '../../utils/payroll';
import { todayWIB } from '../../utils/dates';

interface Props {
  user: UserProfile;
  shifts: WorkShift[];
  /** Tukar shift yang melibatkan user (dimuat AttendanceHub). */
  swaps: ShiftSwap[];
  onChanged: () => void;
}

const STATUS: Record<ShiftSwapStatus, { label: string; color: string }> = {
  pending_admin: { label: 'Menunggu admin', color: colors.warningInk },
  approved: { label: 'Disetujui', color: colors.successInk },
  rejected: { label: 'Ditolak', color: colors.dangerInk },
  cancelled: { label: 'Dibatalkan', color: colors.muted },
};

const DAYS_AHEAD = 14;
const fmtDate = (d: string) => {
  const [, m, day] = d.split('-').map(Number);
  const bulan = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][m - 1];
  return DAY_LABELS[weekdayOf(d)] + ', ' + day + ' ' + bulan;
};

export const ShiftSwapPanel: React.FC<Props> = ({ user, shifts, swaps, onChanged }) => {
  const [colleagues, setColleagues] = useState<UserProfile[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [date, setDate] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    AttendanceService.getColleagues()
      .then((list) =>
        setColleagues(list.filter((u) => u.role === 'employee' && u.id !== user.id && (u.department || '') === (user.department || '')))
      )
      .catch(() => setColleagues([]));
  }, [user.id, user.companyId, user.department]);

  const shiftById = (id?: string | null) => shifts.find((s) => s.id === id) || null;
  const label = (id?: string | null, off?: boolean) => {
    if (off || id === OFF) return 'Libur';
    const s = shiftById(id);
    return s ? s.name + ' ' + s.startTime + '-' + s.endTime : 'Jam kantor';
  };
  const nameOf = (id: string) => (id === user.id ? 'Anda' : colleagues.find((u) => u.id === id)?.fullName || 'Rekan');

  // id shift, OFF, atau null (jam kantor, tidak bisa ditukar)
  const planOf = (u: UserProfile, d: string) => (scheduleFor(u, d, shifts).workday ? shiftIdFor(u, d, shifts) : OFF);

  // Tanggal yang bisa ditukar: 14 hari ke depan, saya dijadwalkan shift atau libur di hari itu
  const dates = useMemo(() => {
    const out: { date: string; shiftId: string }[] = [];
    const base = Date.parse(todayWIB() + 'T00:00:00Z');
    for (let i = 0; i < DAYS_AHEAD; i++) {
      const d = new Date(base + i * 86400e3).toISOString().slice(0, 10);
      const sid = planOf(user, d);
      if (sid) out.push({ date: d, shiftId: sid });
    }
    return out;
  }, [user, shifts]);

  const myShiftOnDate = dates.find((d) => d.date === date)?.shiftId || null;
  const partnerOptions = useMemo(() => {
    if (!date || !myShiftOnDate) return [];
    return colleagues
      .map((u) => ({ u, sid: planOf(u, date) }))
      .filter((x) => x.sid && x.sid !== myShiftOnDate)
      .map((x) => ({ value: x.u.id, label: x.u.fullName + ', ' + label(x.sid) }));
  }, [date, myShiftOnDate, colleagues, shifts]);

  const partner = colleagues.find((u) => u.id === partnerId) || null;
  const incoming = swaps.filter((s) => s.partnerId === user.id && s.status === 'pending_admin');
  const history = swaps.filter((s) => !(s.partnerId === user.id && s.status === 'pending_admin')).slice(0, 10);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      succeed();
      onChanged();
    } catch (e: any) {
      fail();
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = () =>
    run(async () => {
      if (!date || !myShiftOnDate) throw new Error('Pilih tanggal dulu.');
      if (!partner) throw new Error('Pilih rekan yang diajak tukar.');
      await AttendanceService.createShiftSwap({
        companyId: user.companyId,
        department: user.department,
        requesterId: user.id,
        partnerId,
        swapDate: date,
        requesterShiftId: myShiftOnDate,
        partnerShiftId: planOf(partner, date)!,
        note,
      });
      setFormOpen(false);
      setDate('');
      setPartnerId('');
      setNote('');
    });

  return (
    <Card title="Tukar shift" subtitle="Tukar shift atau hari libur dengan rekan satu departemen untuk satu hari, lalu tunggu persetujuan admin.">
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}

      {incoming.map((s) => (
        <View key={s.id} style={styles.incoming}>
          <Text style={styles.strong}>{nameOf(s.requesterId)} mengajukan tukar shift dengan Anda</Text>
          <Text style={styles.line}>
            {fmtDate(s.swapDate)}, jadwal Anda dari {label(s.partnerShiftId, s.partnerOff)} menjadi {label(s.requesterShiftId, s.requesterOff)}.
          </Text>
          {s.note ? <Text style={styles.line}>Alasan: {s.note}</Text> : null}
          <Text style={styles.line}>Menunggu keputusan admin. Jika setuju, Anda tidak perlu melakukan apa-apa.</Text>
          <TouchableOpacity style={styles.textBtn} disabled={busy} accessibilityRole="button"
            onPress={() => { select(); run(() => AttendanceService.setShiftSwapStatus(s.id, 'pending_admin', 'rejected', user.id)); }}>
            <Text style={styles.dangerText}>Tolak tukar shift</Text>
          </TouchableOpacity>
        </View>
      ))}

      {formOpen ? (
        <View style={styles.form}>
          <View>
            <Text style={styles.label}>Tanggal (14 hari ke depan)</Text>
            {dates.length === 0 ? (
              <Text style={styles.line}>Anda belum punya jadwal shift dalam 14 hari ke depan.</Text>
            ) : (
              <View style={styles.dateList}>
                {dates.map((d) => {
                  const on = d.date === date;
                  return (
                    <TouchableOpacity key={d.date} onPress={() => { select(); setDate(d.date); setPartnerId(''); }}
                      style={[styles.date, on && styles.dateOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                      <Text style={[styles.dateDay, on && styles.dateTextOn]}>{fmtDate(d.date)}</Text>
                      <Text style={[styles.dateShift, on && styles.dateTextOn]} numberOfLines={1}>{shiftById(d.shiftId)?.name || 'Libur'}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>

          {date ? (
            <View style={{ zIndex: 10 }}>
              <Text style={styles.label}>Tukar dengan</Text>
              <SelectDropdown
                options={partnerOptions}
                value={partnerId}
                onChange={setPartnerId}
                icon="user"
                placeholder="Pilih rekan"
                emptyText="Tidak ada rekan satu departemen dengan jadwal berbeda pada tanggal ini."
                accessibilityLabel="Rekan tukar shift"
              />
              {partner ? (
                <Text style={[styles.line, { marginTop: 8 }]}>
                  {fmtDate(date)}: Anda menjadi {label(planOf(partner, date))}, {partner.fullName} menjadi {label(myShiftOnDate)}.
                </Text>
              ) : null}
            </View>
          ) : null}

          <View>
            <Text style={styles.label}>Alasan (opsional)</Text>
            <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="Contoh: Ada acara keluarga pagi hari"
              placeholderTextColor={colors.muted} accessibilityLabel="Alasan tukar shift" />
          </View>

          <View style={styles.row}>
            <Button title="Batal" variant="outline" fullWidth={false} style={{ flex: 1 }}
              onPress={() => { setFormOpen(false); setError(null); }} />
            <Button title="Kirim ke admin" fullWidth={false} style={{ flex: 2 }} loading={busy} disabled={!partnerId} onPress={submit} />
          </View>
        </View>
      ) : (
        <Button title="Ajukan tukar shift" variant="outline" onPress={() => { setFormOpen(true); setError(null); }} />
      )}

      {history.length > 0 && (
        <View style={styles.history}>
          <Text style={styles.label}>Riwayat tukar shift</Text>
          {history.map((s, i) => {
            const mine = s.requesterId === user.id;
            const st = STATUS[s.status];
            const canCancel = mine && s.status === 'pending_admin';
            return (
              <View key={s.id} style={[styles.histRow, i > 0 && styles.histRule]}>
                <View style={styles.histHead}>
                  <Text style={styles.strong}>{fmtDate(s.swapDate)}</Text>
                  <Text style={[styles.status, { color: st.color }]}>{st.label}</Text>
                </View>
                <Text style={styles.line}>
                  Dengan {nameOf(mine ? s.partnerId : s.requesterId)}, jadwal Anda dari{' '}
                  {mine ? label(s.requesterShiftId, s.requesterOff) : label(s.partnerShiftId, s.partnerOff)} menjadi{' '}
                  {mine ? label(s.partnerShiftId, s.partnerOff) : label(s.requesterShiftId, s.requesterOff)}.
                </Text>
                {canCancel && (
                  <TouchableOpacity style={styles.textBtn} disabled={busy} accessibilityRole="button"
                    onPress={() => { select(); run(() => AttendanceService.setShiftSwapStatus(s.id, s.status, 'cancelled')); }}>
                    <Text style={styles.dangerText}>Batalkan pengajuan</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </View>
      )}
    </Card>
  );
};

const styles = StyleSheet.create({
  error: { color: colors.dangerInk, fontSize: fontSize.sm, lineHeight: 22, fontWeight: '500', marginBottom: spacing.sm },
  incoming: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md, paddingBottom: spacing.xs },
  strong: { flexShrink: 1, fontSize: fontSize.sm, lineHeight: 22, fontWeight: '600', color: colors.ink },
  line: { fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  textBtn: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  dangerText: { fontSize: fontSize.sm, fontWeight: '500', color: colors.danger },
  row: { flexDirection: 'row', gap: spacing.sm },
  form: { gap: spacing.lg },
  label: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, marginBottom: spacing.xs },
  dateList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  date: {
    minHeight: 56,
    minWidth: 104,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  dateOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  dateTextOn: { color: colors.primaryDark },
  dateDay: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  dateShift: { fontSize: fontSize.xs, color: colors.muted },
  input: {
    minHeight: touch.inputMinHeight,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    fontSize: fontSize.sm,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  history: { marginTop: spacing.lg },
  histRow: { paddingVertical: spacing.sm },
  histRule: { borderTopWidth: 1, borderTopColor: colors.border },
  histHead: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  status: { fontSize: fontSize.sm, lineHeight: 22, fontWeight: '600' },
});
