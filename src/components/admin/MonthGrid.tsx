// Tabel kehadiran sebulan: nama di kiri, tanggal ke samping, jumlah di kanan. Satu kotak membuka rincian harinya.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { AttendanceRecord, OfficeSettings, UserProfile, WorkShift } from '../../types/attendance';
import { AttendanceService } from '../../services/attendanceService';
import { select } from '../../services/feedbackService';
import { colors, fontSize, radius, spacing } from '../../theme';
import { todayWIB } from '../../utils/dates';
import { DAY_WORD, DayStatus, MonthDay, buildMonthDays } from '../../utils/monthDays';
import { monthLabel, scheduleFor } from '../../utils/payroll';
import { deptName } from '../../utils/staff';
import { DAY_PALETTE } from '../user/MonthAttendanceCalendar';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Choices } from '../ui/Chart';
import { DepartmentFilter } from '../ui/DepartmentFilter';
import { Modal } from '../ui/Modal';
import { Text } from '../ui/Text';
import { DayDetail } from './DayDetail';
import { LeaveDetailModal, readableDates } from './LeaveDetailModal';
import { t } from '../../i18n';

interface Props {
  users: UserProfile[];
  offices: OfficeSettings[];
  companyId?: string;
  onSelectEmployee: (u: UserProfile) => void;
}

// Huruf di kotak, supaya arti tidak hanya dari warna
const MARK: Partial<Record<DayStatus, { letter: string; bg: string; text: string }>> = {
  lengkap: { letter: 'H', ...DAY_PALETTE.lengkap },
  lengkap_izin: { letter: 'H', ...DAY_PALETTE.lengkap },
  telat: { letter: 'T', ...DAY_PALETTE.telat },
  satu_sesi: { letter: '1', ...DAY_PALETTE.satu_sesi },
  izin: { letter: 'I', ...DAY_PALETTE.izin },
  sakit: { letter: 'S', ...DAY_PALETTE.sakit },
  absen: { letter: 'A', ...DAY_PALETTE.absen },
  lembur: { letter: 'L', ...DAY_PALETTE.lembur },
  menunggu: { letter: '?', ...DAY_PALETTE.menunggu },
  libur: { letter: '', ...DAY_PALETTE.libur },
};
const LEGEND: DayStatus[] = ['lengkap', 'telat', 'satu_sesi', 'izin', 'sakit', 'absen', 'lembur', 'menunggu', 'libur'];

const TOTALS: { label: string; of: DayStatus[] }[] = [
  { label: 'Hadir', of: ['lengkap', 'lengkap_izin', 'telat', 'satu_sesi'] },
  { label: 'Telat', of: ['telat'] },
  { label: 'Izin', of: ['izin', 'sakit'] },
  { label: 'Alpa', of: ['absen'] },
];
const CHECK: DayStatus[] = ['telat', 'satu_sesi', 'absen'];

const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

interface Row { user: UserProfile; records: AttendanceRecord[]; days: MonthDay[] }

const GridRow = React.memo<{ row: Row; cell: number; onPick: (row: Row, i: number) => void }>(({ row, cell, onPick }) => (
  <View style={styles.row}>
    {row.days.map((d, i) => {
      const mark = MARK[d.status];
      const empty = d.status === 'akan_datang' || d.status === 'belum_bergabung';
      return (
        <TouchableOpacity
          key={d.date}
          disabled={empty}
          onPress={() => onPick(row, i)}
          style={[styles.cell, { minWidth: cell }]}
          accessibilityRole="button"
          accessibilityLabel={t(`${row.user.fullName}, ${i + 1}, ${DAY_WORD[d.status] || 'belum berjalan'}`)}
        >
          <View style={[styles.mark, { backgroundColor: mark?.bg || colors.surfaceSoft }, d.status === 'menunggu' && { borderWidth: 1, borderColor: DAY_PALETTE.menunggu.border }]}>
            <Text style={[styles.letter, { color: mark?.text || colors.muted }]}>{mark?.letter || ''}</Text>
          </View>
        </TouchableOpacity>
      );
    })}
    {TOTALS.map((t) => {
      const n = row.days.filter((d) => t.of.includes(d.status)).length;
      return <Text key={t.label} style={[styles.total, !n && { color: colors.muted, fontWeight: '400' }]}>{n}</Text>;
    })}
  </View>
));

// Tanggal digeser ke samping di HP; mulai dari sekitar hari ini
const DateScroll: React.FC<{ x: number; children: React.ReactNode }> = ({ x, children }) => {
  const ref = useRef<ScrollView>(null);
  useEffect(() => ref.current?.scrollTo({ x, animated: false }), [x]);
  return <ScrollView ref={ref} horizontal style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>{children}</ScrollView>;
};

export const MonthGrid: React.FC<Props> = ({ users, offices, companyId, onSelectEmployee }) => {
  const wide = useWindowDimensions().width >= 1200;
  const today = todayWIB();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [dept, setDept] = useState('');
  const [only, setOnly] = useState<'all' | 'check'>('all');
  const [data, setData] = useState<{ records: AttendanceRecord[]; shifts: WorkShift[] } | null>(null);
  const [error, setError] = useState(false);
  const [picked, setPicked] = useState<{ row: Row; i: number } | null>(null);
  const [opened, setOpened] = useState<AttendanceRecord | null>(null);

  // strict: data yang gagal dimuat tidak boleh terbaca sebagai alpa semua
  const load = useCallback(() => {
    setError(false);
    Promise.all([AttendanceService.getAllAttendances({ strict: true }), AttendanceService.getShifts(companyId)])
      .then(([records, shifts]) => setData({ records, shifts }))
      .catch(() => setError(true));
  }, [companyId]);
  useEffect(load, [load]);

  const staff = useMemo(() => users.filter((u) => u.role === 'employee'), [users]);
  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    const own = new Map<string, AttendanceRecord[]>();
    data.records.forEach((r) => (own.get(r.userId) || own.set(r.userId, []).get(r.userId)!).push(r));
    const [y, m] = month.split('-').map(Number);
    return staff.map((user) => {
      const office = offices.find((o) => (o.companyId ?? null) === (user.companyId ?? null)) || offices[0];
      const records = own.get(user.id) || [];
      return { user, records, days: buildMonthDays(user, records, y, m - 1, (d) => scheduleFor(user, d, data.shifts, office), today) };
    });
  }, [data, staff, offices, month, today]);

  const shown = rows.filter((r) => (!dept || deptName(r.user.department) === dept) && (only === 'all' || r.days.some((d) => d.date < today && CHECK.includes(d.status))));
  const groups = [...new Set(shown.map((r) => deptName(r.user.department)))].sort((a, b) => a.localeCompare(b));
  const pick = useCallback((row: Row, i: number) => {
    select();
    setPicked({ row, i });
  }, []);
  const move = (n: number) => {
    select();
    setMonth((m) => shiftMonth(m, n));
  };
  const cell = wide ? 22 : 40;
  const day = picked && picked.row.days[picked.i];

  return (
    <Card title="Kehadiran sebulan" subtitle="Ketuk satu kotak untuk melihat foto, jam, dan lokasinya.">
      <View style={styles.top}>
        <View style={styles.monthNav}>
          <TouchableOpacity onPress={() => move(-1)} style={styles.navBtn} accessibilityRole="button" accessibilityLabel={t('Bulan sebelumnya')}>
            <Feather name="chevron-left" size={20} color={colors.ink} />
          </TouchableOpacity>
          <Text style={styles.month}>{monthLabel(month)}</Text>
          <TouchableOpacity
            onPress={() => move(1)}
            disabled={month >= today.slice(0, 7)}
            style={[styles.navBtn, month >= today.slice(0, 7) && { opacity: 0.35 }]}
            accessibilityRole="button"
            accessibilityLabel={t('Bulan berikutnya')}
          >
            <Feather name="chevron-right" size={20} color={colors.ink} />
          </TouchableOpacity>
        </View>
        <DepartmentFilter people={staff} value={dept} onChange={setDept} />
        <Choices label="Karyawan yang tampil" options={[{ value: 'all', label: 'Semua' }, { value: 'check', label: 'Perlu dicek' }]} value={only} onChange={setOnly} />
      </View>

      {error ? (
        <View style={styles.state}>
          <Text style={styles.error}>Data kehadiran gagal dimuat.</Text>
          <Button title="Coba lagi" variant="outline" fullWidth={false} onPress={load} />
        </View>
      ) : !data ? (
        <ActivityIndicator color={colors.primary} style={styles.state} />
      ) : (
        <>
          <View style={styles.legend}>
            {LEGEND.map((s) => (
              <View key={s} style={styles.legendItem}>
                <View style={[styles.mark, styles.legendMark, { backgroundColor: MARK[s]!.bg }, s === 'menunggu' && { borderWidth: 1, borderColor: DAY_PALETTE.menunggu.border }]}>
                  <Text style={[styles.letter, { color: MARK[s]!.text }]}>{MARK[s]!.letter}</Text>
                </View>
                <Text style={styles.legendText}>{DAY_WORD[s]}</Text>
              </View>
            ))}
          </View>
          {only === 'check' ? <Text style={styles.muted}>Hanya karyawan yang punya telat, satu sesi, atau alpa di bulan ini.</Text> : null}
          {!shown.length ? <Text style={[styles.muted, styles.state]}>{only === 'check' ? 'Tidak ada yang perlu dicek.' : 'Belum ada karyawan.'}</Text> : null}
          {groups.map((g) => {
            const list = shown.filter((r) => deptName(r.user.department) === g);
            return (
              <View key={g} style={styles.group}>
                {/* Nama di luar area geser, jadi tetap terlihat di HP */}
                <View style={wide ? styles.names : styles.namesNarrow}>
                  <View style={styles.headCell}><Text style={styles.groupName}>{g}</Text></View>
                  {list.map((r) => (
                    <TouchableOpacity key={r.user.id} onPress={() => onSelectEmployee(r.user)} style={styles.nameCell} accessibilityRole="button" accessibilityLabel={t('Lihat riwayat absen ' + r.user.fullName)}>
                      <Text style={styles.name} numberOfLines={2}>{r.user.fullName}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <DateScroll x={!wide && month === today.slice(0, 7) ? Math.max(0, Number(today.slice(8)) - 4) * cell : 0}>
                  <View style={{ flexGrow: 1 }}>
                    <View style={[styles.row, styles.headCell]}>
                      {list[0].days.map((d, i) => (
                        <View key={d.date} style={[styles.cell, { minWidth: cell }]}>
                          <Text style={[styles.headText, d.date === today && styles.headToday]}>{'MSSRKJS'[new Date(d.date + 'T00:00:00Z').getUTCDay()]}</Text>
                          <Text style={[styles.headText, d.date === today && styles.headToday]}>{i + 1}</Text>
                        </View>
                      ))}
                      {TOTALS.map((t) => <Text key={t.label} style={[styles.total, styles.headText]}>{t.label}</Text>)}
                    </View>
                    {list.map((r) => <GridRow key={r.user.id} row={r} cell={cell} onPick={pick} />)}
                  </View>
                </DateScroll>
              </View>
            );
          })}
        </>
      )}

      <Modal visible={!!picked} onClose={() => setPicked(null)} title={picked ? picked.row.user.fullName : ''}>
        {picked && day && (
          <View style={{ gap: spacing.md }}>
            <Text style={styles.date}>{readableDates(day.date)}</Text>
            <DayDetail day={day} records={picked.row.records} offices={offices} onOpen={setOpened} />
            <Button
              title="Lihat riwayat absen"
              variant="outline"
              onPress={() => {
                setPicked(null);
                onSelectEmployee(picked.row.user);
              }}
            />
          </View>
        )}
      </Modal>
      <LeaveDetailModal visible={!!opened} onClose={() => setOpened(null)} record={opened} />
    </Card>
  );
};

const styles = StyleSheet.create({
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md, zIndex: 2 },
  monthNav: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  navBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md },
  month: { minWidth: 150, textAlign: 'center', fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  state: { paddingVertical: spacing.xl, alignItems: 'center', gap: spacing.sm },
  error: { fontSize: fontSize.sm, color: colors.dangerInk },
  muted: { fontSize: fontSize.sm, color: colors.muted },
  date: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.xs, marginBottom: spacing.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendMark: { width: 22, height: 22, flex: undefined },
  legendText: { fontSize: fontSize.xs, color: colors.ink },
  group: { flexDirection: 'row', marginTop: spacing.md },
  names: { width: 160 },
  namesNarrow: { width: 116 },
  headCell: { height: 44, justifyContent: 'center', alignItems: 'stretch', borderBottomWidth: 1, borderBottomColor: colors.borderStrong },
  groupName: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  nameCell: { height: 44, justifyContent: 'center', paddingRight: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.border },
  name: { fontSize: fontSize.xs, lineHeight: 17, fontWeight: '500', color: colors.ink },
  row: { flexDirection: 'row', height: 44, borderBottomWidth: 1, borderBottomColor: colors.border },
  cell: { flex: 1, paddingHorizontal: 1, justifyContent: 'center' },
  mark: { height: 32, borderRadius: radius.xs, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: fontSize.xs, fontWeight: '600' },
  headText: { fontSize: fontSize.xs, lineHeight: 17, fontWeight: '400', color: colors.muted, textAlign: 'center', fontVariant: ['tabular-nums'] },
  headToday: { color: colors.primaryDark, fontWeight: '700' },
  total: { width: 42, alignSelf: 'center', textAlign: 'center', fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
});
